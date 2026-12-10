import React, {createContext, useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {activeUser, signIn, signOut} from './demoApi';

const AuthContext = createContext();
export default AuthContext;
export function AuthProvider({children}) {
  const [user,setUser] = useState(activeUser);
  const navigate = useNavigate();
  async function loginUser(event) {
    event.preventDefault();
    const fields=event.currentTarget.elements;
    const next=await signIn(fields.username.value,fields.password.value);
    if (!next) {window.alert('Please check the demo email and password.'); return;}
    setUser(next); navigate('/');
  }
  function logoutUser() {signOut(); setUser(null); navigate('/');}
  return <AuthContext.Provider value={{user,loginUser,logoutUser}}>{children}</AuthContext.Provider>;
}
